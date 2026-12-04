import { expect, it } from "vitest";
import {
  BAND_HALF,
  CENTER_ROW,
  LINE_PIXEL_WIDTH,
  WIDTH,
  bandCovered,
  capTexels,
  referenceCovered,
} from "../../../tests/browser/fixtures/node-wide-line-expected.mjs";

function bandRowCount(pixelWidth: number): number {
  let rows = 0;
  for (let by = 0; by < 32; by++)
    if (bandCovered(WIDTH / 2, by + 0.5, pixelWidth)) rows++;
  return rows;
}

it("exclusive half-width bands keep odd line widths inside the closed-form model", () => {
  expect(LINE_PIXEL_WIDTH % 2).toBe(0);
  expect(bandRowCount(4)).toBe(4);
  expect(bandRowCount(5)).toBe(5);
  expect(BAND_HALF).toBe(LINE_PIXEL_WIDTH / 2);
  expect(Number.isInteger(CENTER_ROW - BAND_HALF)).toBe(true);
  expect(Number.isInteger(CENTER_ROW + BAND_HALF)).toBe(true);
});

it("cap texels sit outside the butt band but inside the stadium", () => {
  const caps = capTexels();
  expect(caps.length).toBeGreaterThan(0);
  const perEnd = caps.filter(([bx]) => bx < WIDTH / 2).length;
  expect(perEnd).toBe(caps.length / 2);
  for (const [bx, by] of caps) {
    const px = bx + 0.5,
      py = by + 0.5;
    expect(bandCovered(px, py)).toBe(false);
    expect(referenceCovered(px, py)).toBe(true);
  }
});
