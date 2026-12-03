import { expect, test, type Page } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  expectedAsymmetricRow,
  expectedViewport,
  expectedViewportUv,
  insideRect,
  referenceViewportY,
} from "./shader-screen-bindings-asymmetric-expected.mjs";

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
  side: string;
  flip: boolean;
  negX: boolean;
  width: number;
  height: number;
  determinant: number;
  actual: number[];
  reference: number[];
}

/** Per-channel tolerance: a fraction of one unit at the value's magnitude, as in the depth checks. */
function channelUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

/**
 * The tolerance has to be able to tell two neighbouring texels apart, or a
 * one-pixel shift in `screenCoordinate`/`screenUV` would pass. The unit is
 * ~2^-10 of the value's magnitude (about 0.7 half-float ulp), and a texel
 * step is 1 pixel of coordinate or 1/width of UV — three orders of magnitude
 * larger at these sizes. A future widening of this factor is a silent loss of
 * that discrimination, so it is asserted here rather than trusted.
 */
test("the comparison tolerance stays far below one texel", () => {
  for (const value of [0.5, 1.5, 3.5, 0.0833, 6]) {
    const tolerance = channelUnit(value) * 0.75;
    expect(tolerance, `value ${value}`).toBeLessThan(value * 0.01 + 1e-3);
  }
  // One texel apart at the fixture's smallest destination (6 px wide).
  expect(channelUnit(0.5) * 0.75).toBeLessThan(1 / 6 / 100);
  expect(channelUnit(1.5) * 0.75).toBeLessThan(1 / 100);
});

const label = (row: ScreenRow) =>
  `${row.op} dpr ${row.dpr} ${row.w}x${row.h} rect ${JSON.stringify(row.rect)}`;

/** The texel at the middle of the rectangle, in readback order (row 0 = bottom). */
function rectOffset(row: ScreenRow): number {
  const bx = row.rect.x + (row.rect.width >> 1);
  const by = row.rect.y + (row.rect.height >> 1);
  return 4 * (by * row.w + bx);
}

async function probe(page: Page, gpu: boolean) {
  await loadProbe(
    page,
    "shader-screen-bindings-asymmetric-page.mjs",
    "[data-shader-screen-bindings-asymmetric=ready]",
  );
  return page.evaluate(
    (g) =>
      (
        window as unknown as {
          shaderScreenBindingsAsymmetricProbe(g: boolean): Promise<{
            screen: ScreenRow[];
            facing: FacingRow[];
          }>;
        }
      ).shaderScreenBindingsAsymmetricProbe(g),
    gpu,
  );
}

export function registerShaderScreenBindingsAsymmetricTest(): void {
  /**
   * The passes must actually be asymmetric — otherwise the rest of this file
   * proves nothing. The shipped `shader-screen-bindings-page.mjs` feeds only
   * rects with 2*y + height == target height, and that identity is what lets a
   * bottom-up and a top-down y origin agree (see its comment at `passes`).
   */
  test("the asymmetric passes really are asymmetric", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    const seen = new Map<string, ScreenRow>();
    for (const row of screen)
      seen.set(`${row.w}x${row.h}@${JSON.stringify(row.rect)}`, row);
    expect(seen.size, "distinct destinations").toBe(4);
    for (const row of seen.values()) {
      const { y, height } = row.rect;
      expect(
        2 * y + height,
        `${label(row)}: 2*y + height must differ from the target height`,
      ).not.toBe(row.h);
    }
  });

  /**
   * Every texel of every row against an oracle that imports neither engine.
   * The `viewportUV` row is scored against each engine's own `viewport`,
   * because that is what r187 documents the quotient to be built from; the
   * cross-engine agreement of those two `viewport` values is the separate test
   * above, and it is the one the asymmetric rects exist to try.
   */
  test("asymmetric screen rows match an independent oracle on both engines", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    expect(screen.length, "rows").toBe(20);
    for (const op of [
      "screenCoordinate",
      "screenSize",
      "screenUV",
      "viewportUV",
    ]) {
      expect(screen.filter((row) => row.op === op).length, op).toBe(4);
    }
    for (const row of screen) {
      if (row.op === "viewport") continue;
      for (let by = 0; by < row.h; by++) {
        for (let bx = 0; bx < row.w; bx++) {
          const offset = 4 * (by * row.w + bx);
          const actual = row.actual.slice(offset, offset + 4);
          const reference = row.reference.slice(offset, offset + 4);
          const expected = expectedAsymmetricRow(row.op, row, bx, by);
          const actualExpected =
            expectedViewportUv(row.op, row, bx, by, "native") ?? expected;
          const referenceExpected =
            expectedViewportUv(row.op, row, bx, by, "reference") ?? expected;
          if (actualExpected === null) {
            expect(actual, `${label(row)} fourJS clear ${bx},${by}`).toEqual([
              0, 0, 0, 0,
            ]);
            expect(reference, `${label(row)} r187 clear ${bx},${by}`).toEqual([
              0, 0, 0, 0,
            ]);
            continue;
          }
          if (referenceExpected === null) {
            expect(reference, `${label(row)} r187 clear ${bx},${by}`).toEqual([
              0, 0, 0, 0,
            ]);
            continue;
          }
          for (let c = 0; c < 4; c++) {
            const unit = channelUnit(actualExpected[c]);
            expect(
              Math.abs(actual[c] - actualExpected[c]),
              `${label(row)} fourJS texel ${bx},${by} c${c}`,
            ).toBeLessThanOrEqual(unit * 0.75);
            expect(
              Math.abs(reference[c] - referenceExpected[c]),
              `${label(row)} r187 texel ${bx},${by} c${c}`,
            ).toBeLessThanOrEqual(unit * 0.75);
          }
        }
      }
    }
  });

  /**
   * Both engines cover the same texels. A y-origin mismatch between the two
   * rectangle conventions moves the rectangle on one side only, which this
   * reads as missing rows on one engine and extra rows on the other.
   */
  test("both engines cover the same texels of every asymmetric rect", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    const covered = (row: ScreenRow, pixels: number[]) => {
      const texels: string[] = [];
      for (let by = 0; by < row.h; by++)
        for (let bx = 0; bx < row.w; bx++)
          if (pixels[4 * (by * row.w + bx) + 3] > 0.5)
            texels.push(`${bx},${by}`);
      return texels;
    };
    for (const row of screen) {
      const oracle: string[] = [];
      for (let by = 0; by < row.h; by++)
        for (let bx = 0; bx < row.w; bx++)
          if (insideRect(row.rect, bx, by)) oracle.push(`${bx},${by}`);
      expect(covered(row, row.actual), `${label(row)} fourJS coverage`).toEqual(
        oracle,
      );
      expect(
        covered(row, row.reference),
        `${label(row)} r187 coverage`,
      ).toEqual(oracle);
    }
  });

  /**
   * `viewport` reports each engine's own rectangle, and the two only coincide
   * when 2*y + height == target height — which no pass here satisfies. So the
   * numbers must differ, by exactly the rectangle height, while describing the
   * same physical band.
   */
  test("viewport differs between the engines by the rectangle height", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    for (const row of screen.filter((each) => each.op === "viewport")) {
      const offset = rectOffset(row);
      const actual = row.actual.slice(offset, offset + 4);
      const reference = row.reference.slice(offset, offset + 4);
      const native = expectedViewport(row, "native");
      const ref = expectedViewport(row, "reference");
      for (let c = 0; c < 4; c++) {
        expect(actual[c], `${label(row)} fourJS viewport c${c}`).toBe(
          native[c],
        );
        expect(reference[c], `${label(row)} r187 viewport c${c}`).toBe(ref[c]);
      }
      // x, width and height agree; y differs by h - 2*y - height.
      expect(actual[0], `${label(row)} viewport x`).toBe(reference[0]);
      expect(actual[2], `${label(row)} viewport width`).toBe(reference[2]);
      expect(actual[3], `${label(row)} viewport height`).toBe(reference[3]);
      expect(actual[1], `${label(row)} viewport y must not coincide`).not.toBe(
        reference[1],
      );
      expect(
        Math.abs(actual[1] - reference[1]),
        `${label(row)} viewport y gap`,
      ).toBe(Math.abs(row.h - 2 * row.rect.y - row.rect.height));
      // Same physical band: r187's y for fourJS's rectangle is r187's y.
      expect(
        referenceViewportY(
          {
            x: actual[0],
            y: actual[1],
            width: actual[2],
            height: actual[3],
          },
          row.h,
        ),
        `${label(row)} r187 y for fourJS's rect`,
      ).toBe(reference[1]);
    }
  });

  /**
   * The parity claim for the credited name: one number, two engines. On the
   * asymmetric rects a fourJS `viewport` that reports the bottom-left y while
   * r187 reports the top-left y disagrees here, which is the defect this test
   * is for.
   */
  test("viewport is the same value on both engines", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    for (const row of screen.filter((each) => each.op === "viewport")) {
      const offset = rectOffset(row);
      expect(
        row.actual.slice(offset, offset + 4),
        `${label(row)} fourJS vs r187 viewport`,
      ).toEqual(row.reference.slice(offset, offset + 4));
    }
  });

  /**
   * `viewportUV`, read off-center. The shipped fixture carries the quotient in
   * a spare channel of the `screenUV` row and only asserts it *differs* from
   * screenUV; that passes for any divisor, so this checks the number.
   */
  /**
   * `viewportUV` read off-center, per engine, with the number checked rather
   * than only its inequality against `screenUV`. The shipped fixture carries
   * the quotient in a spare channel of the `screenUV` row and asserts only that
   * the two differ, which any wrong divisor satisfies.
   */
  test("viewportUV matches the r187 composition off-center", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(120_000);
    const { screen } = await probe(page, testInfo.project.name === "webgpu");
    for (const row of screen.filter((each) => each.op === "viewportUV")) {
      for (let by = row.rect.y; by < row.rect.y + row.rect.height; by++) {
        for (let bx = row.rect.x; bx < row.rect.x + row.rect.width; bx++) {
          const offset = 4 * (by * row.w + bx);
          const nativeExpected =
            expectedViewportUv(row.op, row, bx, by, "native") ??
            expectedViewportUv(row.op, row, bx, by, "reference");
          const refExpected = expectedViewportUv(
            row.op,
            row,
            bx,
            by,
            "reference",
          );
          expect(nativeExpected, `${label(row)} uv at ${bx},${by}`).not.toBe(
            null,
          );
          expect(refExpected, `${label(row)} uv at ${bx},${by}`).not.toBe(null);
          if (nativeExpected === null || refExpected === null) continue;
          for (let c = 0; c < 2; c++) {
            // Half-float storage: score with the same per-channel unit the
            // other rows use, not a decimal place.
            expect(
              Math.abs(row.actual[offset + c] - nativeExpected[c]),
              `${label(row)} fourJS uv${c} at ${bx},${by}`,
            ).toBeLessThanOrEqual(channelUnit(nativeExpected[c]) * 0.75);
            expect(
              Math.abs(row.reference[offset + c] - refExpected[c]),
              `${label(row)} r187 uv${c} at ${bx},${by}`,
            ).toBeLessThanOrEqual(channelUnit(refExpected[c]) * 0.75);
          }
        }
      }
    }
  });

  /**
   * The facing matrix: material side x winding x negative model-matrix
   * determinant. The shipped facing rows use one double-sided material at unit
   * scale, so r187's `frontFaceCW` and fourJS's `renderItemFace` determinant
   * flip are never exercised there. A single-sided material makes the flip
   * visible as culling, and a negative determinant is the case that has to
   * agree.
   */
  test("frontFacing and culling agree across side, winding and negative scale", async ({
    page,
  }, testInfo) => {
    testInfo.setTimeout(180_000);
    const { facing } = await probe(page, testInfo.project.name === "webgpu");
    expect(facing.length, "facing rows").toBe(12);
    const coverage = (row: FacingRow, pixels: number[]) => {
      const texels: string[] = [];
      for (let by = 0; by < row.height; by++)
        for (let bx = 0; bx < row.width; bx++)
          if (pixels[4 * (by * row.width + bx) + 3] > 0.5)
            texels.push(`${bx},${by}`);
      return texels;
    };
    let negativeDeterminants = 0;
    for (const row of facing) {
      const name = `${row.side}/${row.flip ? "flip" : "noflip"}/${row.negX ? "negX" : "posX"}`;
      if (row.determinant < 0) negativeDeterminants += 1;
      const native = coverage(row, row.actual);
      const reference = coverage(row, row.reference);
      expect(native, `${name} coverage`).toEqual(reference);
      // Double-sided always draws; a single-sided material draws only when the
      // face it keeps is the one presented, which is what the determinant flip
      // decides. Whatever the answer, both engines must give it.
      expect(native.length, `${name} drawn or culled on both`).toBe(
        reference.length,
      );
      for (const texel of native) {
        const [bx, by] = texel.split(",").map(Number);
        const offset = 4 * (by * row.width + bx);
        expect(
          row.actual.slice(offset, offset + 4),
          `${name} fourJS ${texel}`,
        ).toEqual(row.reference.slice(offset, offset + 4));
      }
    }
    expect(negativeDeterminants, "rows with a flipped determinant").toBe(6);
  });
}
