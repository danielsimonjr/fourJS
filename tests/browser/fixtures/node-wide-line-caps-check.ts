import { expect, test } from "@playwright/test";
import { loadProbe } from "./cube-background-check.js";
import {
  BACKGROUND,
  HEIGHT,
  OVERRIDE_OPACITY,
  ROWS,
  SEGMENT_Y,
  START_PX,
  END_PX,
  CENTER_ROW,
  WIDTH,
  bandCovered,
  capTexels,
  rowColor,
  type WideLineRow,
} from "./node-wide-line-expected.mjs";

interface FrameRow {
  kind: string;
  actual: number[];
  reference: number[];
}

const label = (kind: string) => `wide line ${kind}`;

function frameOf(rows: FrameRow[], kind: string): FrameRow {
  const row = rows.find((r) => r.kind === kind);
  expect(row, `${kind} row`).toBeDefined();
  return row as FrameRow;
}

/** Per-channel unit derived from the value's magnitude, as the depth checks do. */
function channelUnit(value: number): number {
  return 2 ** Math.max(-24, Math.floor(Math.log2(Math.abs(value || 1))) - 10);
}

function texel(frame: number[], bx: number, by: number): number[] {
  const o = 4 * (by * WIDTH + bx);
  return [frame[o], frame[o + 1], frame[o + 2], frame[o + 3]];
}

/**
 * The endcap texels r187 paints and fourJS leaves at the background.
 *
 * The plan's #1403b scope is "compared, or narrowed with exact remaining
 * scope", and the packet ships as the closer for #1403. Narrowing is only
 * honest if the narrowed region is recorded as an open parity gap, not as a
 * match — so this file holds fourJS to r187's own coverage shape at the caps:
 * every texel r187 fills with the row's colour must carry the same colour in
 * fourJS's frame on both engines. It is expected to fail until fourJS's
 * `wideLineGeometry` grows a round cap, which is a real gap the PR's ledger
 * text currently records only as a "divergence".
 */
export function registerWideLineCapParityTest(): void {
  test("the fourJS wide line fills r187's endcap texels on both backends", async ({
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
    const caps = capTexels();
    expect(caps.length, "r187's cap texel list is non-empty").toBeGreaterThan(
      0,
    );
    const problems: string[] = [];
    for (const spec of ROWS) {
      const row = frameOf(rows, spec.kind);
      const want = rowColor(spec);
      for (const [bx, by] of caps) {
        const got = texel(row.actual, bx, by);
        for (let c = 0; c < 4; c++) {
          const unit = channelUnit(want[c]);
          if (Math.abs(got[c] - want[c]) > unit * 0.75)
            problems.push(
              `${spec.kind} texel ${bx},${by} channel ${c}: fourJS ${got[c]} want r187's ${want[c]} ±${unit * 0.75}`,
            );
        }
      }
    }
    expect(problems.slice(0, 24), label("endcap")).toEqual([]);
    expect(problems.length, "endcap texels fourJS leaves uncovered").toBe(0);
  });
}

/**
 * Two properties of the comparison the PR relies on but does not pin.
 *
 * Both run on the frames the probe already returned, so they cost no extra
 * render. They are written as positive assertions on the oracle so a future
 * widening of the tolerance cannot quietly make them vacuous.
 */
export function registerWideLineShapeSensitivityTest(): void {
  test("the wide-line comparison is asymmetric and width-sensitive", async ({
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

    // (a) opacityNode writes raw alpha under NoBlending: the opacity row must
    // differ from the colour row in alpha ALONE, on both engines.
    const colored = frameOf(rows, "color");
    const faded = frameOf(rows, "opacity");
    for (const [engine, frame] of [
      ["fourJS", faded.actual],
      ["r187", faded.reference],
    ] as const) {
      const base = engine === "fourJS" ? colored.actual : colored.reference;
      let rgbDiffs = 0;
      const alphas = new Set<string>();
      for (let i = 0; i < WIDTH * HEIGHT; i++) {
        for (let c = 0; c < 3; c++)
          if (base[4 * i + c] !== frame[4 * i + c]) rgbDiffs++;
        alphas.add(frame[4 * i + 3].toFixed(3));
      }
      expect(rgbDiffs, `${engine} opacity row differs from colour in RGB`).toBe(
        0,
      );
      // The fractional alpha must actually appear: a row left at alpha 1 is
      // the colour row renamed, and would pass an equality check the wrong
      // way. `0.5` is the override; the decode may land one half-float step
      // below it (0.4998/0.5002), so the set is compared by magnitude.
      const fractional = [...alphas].map(Number).filter((a) => a > 0 && a < 1);
      expect(fractional.length, `${engine} fractional alphas`).toBeGreaterThan(
        0,
      );
      for (const a of fractional)
        expect(
          Math.abs(a - OVERRIDE_OPACITY),
          `${engine} fractional alpha ${a} is the override`,
        ).toBeLessThan(2 ** -8);
    }

    // (b) The asymmetric probe: the band sits off the vertical middle, so a
    // vertically mirrored frame must NOT satisfy the oracle. If SEGMENT_Y were
    // 0 (or the oracle centred), this assertion would be the only thing that
    // noticed.
    expect(
      Math.abs(SEGMENT_Y),
      "the probe is off the frame's vertical middle",
    ).toBeGreaterThan(0);
    const mirrored: string[] = [];
    for (let by = 0; by < HEIGHT; by++)
      for (let bx = 0; bx < WIDTH; bx++) {
        const want = bandCovered(bx + 0.5, by + 0.5);
        const got = bandCovered(bx + 0.5, HEIGHT - 1 - by + 0.5);
        if (want !== got) mirrored.push(`${bx},${by}`);
      }
    expect(
      mirrored.length,
      "a row-flipped readback must not reproduce the band",
    ).toBeGreaterThan(0);
  });
}

/**
 * `rowColor` is the single source the fixture draws from; a change to
 * `OVERRIDE_OPACITY` that the fixture ignores would leave the fade row equal
 * to the colour row. This pins that the two rows' authored colours differ.
 */
test("the fade row is authored, not inherited", () => {
  const color = ROWS.find((r: WideLineRow) => r.kind === "color");
  const opacity = ROWS.find((r: WideLineRow) => r.kind === "opacity");
  expect(color, "colour row").toBeDefined();
  expect(opacity, "opacity row").toBeDefined();
  const c = rowColor(color as WideLineRow);
  const o = rowColor(opacity as WideLineRow);
  expect(c.slice(0, 3)).toEqual(o.slice(0, 3));
  expect(c[3]).toBe(1);
  expect(o[3]).toBe(OVERRIDE_OPACITY);
  expect(rowColor({ kind: "baseline" })).toEqual([1, 1, 1, 1]);
  expect(BACKGROUND).not.toEqual([1, 1, 1, 1]);
  // Band geometry sanity: the endpoints are inside the frame and the band
  // spans a whole number of pixels vertically.
  expect(START_PX).toBeGreaterThan(0);
  expect(END_PX).toBeLessThan(WIDTH);
  expect(CENTER_ROW % 1).toBe(0);
});
