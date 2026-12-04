import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BACKGROUND,
  expectedTexel,
  HEIGHT,
  ROWS,
  WIDTH,
  type PointsSpriteRow,
} from "./node-points-sprite-expected.mjs";

interface FrameRow {
  family: string;
  kind: string;
  actual: number[];
  reference: number[];
}

/** Per-channel tolerance: a fraction of one unit at the value's magnitude, as in the depth checks. */
function channelUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

const label = (row: FrameRow) => `${row.family} ${row.kind}`;

function frameOf(rows: FrameRow[], family: string, kind: string): FrameRow {
  const row = rows.find((r) => r.family === family && r.kind === kind);
  expect(row, `${family} ${kind} row`).toBeDefined();
  return row as FrameRow;
}

/**
 * Per-texel three-way check: the CPU oracle, fourJS and r187 agree on every
 * channel of every texel. Mismatches are accumulated and reported with their
 * texel, channel and values — one expect per row keeps the runner fast, the
 * loop itself still visits every texel.
 */
function compareFrame(row: FrameRow, spec: PointsSpriteRow): void {
  expect(row.actual.length, label(row)).toBe(WIDTH * HEIGHT * 4);
  expect(row.reference.length, label(row)).toBe(WIDTH * HEIGHT * 4);
  const problems: string[] = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) {
      const expected = expectedTexel(spec, bx, by);
      const offset = 4 * (by * WIDTH + bx);
      for (let c = 0; c < 4; c++) {
        const value = expected[c];
        const unit = channelUnit(value);
        const actual = row.actual[offset + c];
        const reference = row.reference[offset + c];
        if (
          Math.abs(actual - value) > unit * 0.75 ||
          Math.abs(reference - value) > unit * 0.75 ||
          actual !== reference
        )
          problems.push(
            `texel ${bx},${by} channel ${c}: fourJS ${actual} r187 ${reference} expected ${value} ±${unit * 0.75}`,
          );
      }
    }
  expect(problems.slice(0, 32), label(row)).toEqual([]);
  expect(problems.length, `${label(row)} mismatch count`).toBe(0);
}

/**
 * Compares the point and sprite node-material overrides with r187 on whichever
 * Playwright project loads the probe. The `webgpu` project runs the page
 * through `WebgpuRenderer` and r187's WebGPU backend.
 */
export function registerPointsSpriteTest(): void {
  test("point and sprite node overrides match r187 on both backends", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "node-points-sprite-page.mjs",
      "[data-points-sprite=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            pointsSpriteProbe(g: boolean): Promise<FrameRow[]>;
          }
        ).pointsSpriteProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBe(ROWS.length);
    for (const spec of ROWS) {
      compareFrame(frameOf(rows, spec.family, spec.kind), spec);
    }
    const baseline = (family: string) => frameOf(rows, family, "baseline");
    // scaleNode 1 matches the un-overridden frame; scaleNode 2 does not.
    for (const family of ["points", "sprites"]) {
      const base = baseline(family);
      const one = frameOf(rows, family, "scale-1");
      const two = frameOf(rows, family, "scale-2");
      expect(
        one.actual,
        `${label(one)} matches the un-overridden frame`,
      ).toEqual(base.actual);
      expect(
        one.reference,
        `${label(one)} matches the un-overridden frame`,
      ).toEqual(base.reference);
      expect(two.actual, `${label(two)} rescales`).not.toEqual(base.actual);
      expect(two.reference, `${label(two)} rescales`).not.toEqual(
        base.reference,
      );
    }
    // positionNode moves every point: the frame is not the baseline's.
    for (const family of ["points", "sprites"]) {
      const moved = frameOf(rows, family, "position");
      expect(moved.actual, `${label(moved)} shifts`).not.toEqual(
        baseline(family).actual,
      );
      expect(moved.reference, `${label(moved)} shifts`).not.toEqual(
        baseline(family).reference,
      );
    }
    // colorNode paints the override colour; the plain material colour does not.
    for (const family of ["points", "sprites"]) {
      const colored = frameOf(rows, family, "color");
      const plain = frameOf(rows, family, "material-color");
      const faded = frameOf(rows, family, "opacity");
      expect(colored.actual, `${label(colored)} recolours`).not.toEqual(
        baseline(family).actual,
      );
      expect(
        plain.actual,
        `${label(plain)} fails the colorNode row`,
      ).not.toEqual(colored.actual);
      expect(
        plain.reference,
        `${label(plain)} fails the colorNode row`,
      ).not.toEqual(colored.reference);
      expect(faded.actual, `${label(faded)} blends`).not.toEqual(
        colored.actual,
      );
      expect(faded.reference, `${label(faded)} blends`).not.toEqual(
        colored.reference,
      );
    }
    // Every drawn row leaves its override visible somewhere on both engines:
    // no row is a constant frame or the clear colour alone.
    for (const row of rows) {
      const drawn = (frame: number[]) =>
        frame.some((value, i) => value !== BACKGROUND[i % 4]);
      expect(drawn(row.actual), `${label(row)} draws`).toBe(true);
      expect(drawn(row.reference), `${label(row)} draws`).toBe(true);
    }
  });
}
