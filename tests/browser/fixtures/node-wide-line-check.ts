import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BACKGROUND,
  HEIGHT,
  ROWS,
  WIDTH,
  expectedTexel,
  type WideLineRow,
} from "./node-wide-line-expected.mjs";

interface FrameRow {
  kind: string;
  actual: number[];
  reference: number[];
}

/** Per-channel tolerance: a fraction of one unit at the value's magnitude, as in the depth checks. */
function channelUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

const label = (row: FrameRow) => `wide line ${row.kind}`;

function frameOf(rows: FrameRow[], kind: string): FrameRow {
  const row = rows.find((r) => r.kind === kind);
  expect(row, `${kind} row`).toBeDefined();
  return row as FrameRow;
}

/**
 * Per-texel three-way check. Both engines share the oracle's stadium coverage
 * (round endcaps included) and must match r187 bit-exactly after the half-float
 * decode on every texel.
 */
function compareFrame(row: FrameRow, spec: WideLineRow): void {
  expect(row.actual.length, label(row)).toBe(WIDTH * HEIGHT * 4);
  expect(row.reference.length, label(row)).toBe(WIDTH * HEIGHT * 4);
  const problems: string[] = [];
  for (let by = 0; by < HEIGHT; by++)
    for (let bx = 0; bx < WIDTH; bx++) {
      const expected = expectedTexel(spec, bx, by);
      const offset = 4 * (by * WIDTH + bx);
      for (let c = 0; c < 4; c++) {
        const unit = channelUnit(expected[c]);
        const actual = row.actual[offset + c];
        const reference = row.reference[offset + c];
        if (Math.abs(actual - expected[c]) > unit * 0.75)
          problems.push(
            `fourJS texel ${bx},${by} channel ${c}: ${actual} expected ${expected[c]} ±${unit * 0.75}`,
          );
        if (Math.abs(reference - expected[c]) > unit * 0.75)
          problems.push(
            `r187 texel ${bx},${by} channel ${c}: ${reference} expected ${expected[c]} ±${unit * 0.75}`,
          );
        if (actual !== reference)
          problems.push(
            `texel ${bx},${by} channel ${c}: fourJS ${actual} r187 ${reference}`,
          );
      }
    }
  expect(problems.slice(0, 32), label(row)).toEqual([]);
  expect(problems.length, `${label(row)} mismatch count`).toBe(0);
}

/**
 * Compares the wide-line node-material overrides with r187 on whichever
 * Playwright project loads the probe. The `webgpu` project runs the page
 * through `WebgpuRenderer` and r187's WebGPU backend.
 */
export function registerWideLineNodeTest(): void {
  test("wide-line node overrides match r187 on both backends", async ({
    page,
  }, testInfo) => {
    await loadProbe(
      page,
      "node-wide-line-page.mjs",
      "[data-wide-line-node=ready]",
    );
    const rows = await page.evaluate(
      (gpu) =>
        (
          window as unknown as {
            wideLineNodeProbe(g: boolean): Promise<FrameRow[]>;
          }
        ).wideLineNodeProbe(gpu),
      testInfo.project.name === "webgpu",
    );
    expect(rows.length).toBe(ROWS.length);
    for (const spec of ROWS) compareFrame(frameOf(rows, spec.kind), spec);
    const baseline = frameOf(rows, "baseline");
    const colored = frameOf(rows, "color");
    const faded = frameOf(rows, "opacity");
    const graphFade = frameOf(rows, "opacity-graph");
    const plain = frameOf(rows, "material-color");
    // colorNode recolours the band; the plain material colour fails that row.
    expect(colored.actual, `${label(colored)} recolours`).not.toEqual(
      baseline.actual,
    );
    expect(colored.reference, `${label(colored)} recolours`).not.toEqual(
      baseline.reference,
    );
    expect(plain.actual, `${label(plain)} fails the colorNode row`).not.toEqual(
      colored.actual,
    );
    expect(
      plain.reference,
      `${label(plain)} fails the colorNode row`,
    ).not.toEqual(colored.reference);
    // opacityNode writes its alpha raw under NoBlending: the frame differs
    // from the colour row on both engines even though the RGB matches.
    expect(faded.actual, `${label(faded)} fades`).not.toEqual(colored.actual);
    expect(faded.reference, `${label(faded)} fades`).not.toEqual(
      colored.reference,
    );
    expect(
      graphFade.actual,
      `${label(graphFade)} fades through graph alpha`,
    ).not.toEqual(colored.actual);
    expect(
      graphFade.reference,
      `${label(graphFade)} fades through graph alpha`,
    ).not.toEqual(colored.reference);
    expect(
      faded.actual,
      `${label(faded)} material.opacity matches graph α 0.5`,
    ).toEqual(graphFade.actual);
    expect(
      faded.reference,
      `${label(faded)} opacityNode matches graph α 0.5`,
    ).toEqual(graphFade.reference);
    // Every row leaves its override visible somewhere on both engines: no row
    // is a constant frame or the clear colour alone.
    for (const row of rows) {
      const drawn = (frame: number[]) =>
        frame.some((value, i) => value !== BACKGROUND[i % 4]);
      expect(drawn(row.actual), `${label(row)} draws`).toBe(true);
      expect(drawn(row.reference), `${label(row)} draws`).toBe(true);
    }
  });
}
